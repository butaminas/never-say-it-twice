> **Historical design notes, written before and during the build.** Parts were changed or dropped; the README describes what was built.

# Team memory: design (proposal)

Status: **design agreed, not built.** The user's decisions below override the report where they differ.

**Decided by the user, 2026-12-05:**
- **When:** team sync is built after the six jobs pass, but the plugin is structured for it from day 1 (the day-1 items in section 4). The aim is a plugin that is useful to teams beyond the challenge, not only points.
- **Lasting conventions** (no end date, whole repo or a folder) go into the project's `CLAUDE.md` or a `paths:` rule and reach colleagues by commit. The team repo carries what native files can't: holds, decisions in flight, task or moment scope, lessons, anything for another repo (open question 1, option a).
- **Blocks are shared** (overrides the report's recommendation in 3.8 and open question 3). Reason, in the user's words: "no one reads notices", people rush and work on several features at once. A block earned on any teammate's machine applies to the whole team, and **anyone on the team can remove a block** that is no longer relevant. See "Shared blocks" below.
- **Team mode is opt-in by configuration** (open question 2). The plugin never guesses that there is a team; it stays solo until someone enables team mode for that machine and gives the repo URL. Once enabled, memories marked `team` are shared without asking each time, with the one-line notice; personal and one-day remarks stay local.

### Accepted trade-offs (decided 2026-12-05)

- **No review step:** accepted. More fine-grained configuration (for example a review mode, or who may add blocks) is a later extension, only if there is time.
- **One more repo per team:** accepted for the value it gives.
- **Git as the transport:** accepted. It is the one sync tool already set up on every developer's machine.

### Shared blocks (decided 2026-12-05)

Replaces the "Blocks (job 6)" part of 3.8.

- **A block is a memory too**, of kind `block`, with:
  - the action pattern (a command, or file paths);
  - the rule it enforces;
  - who earned it, and on which machine;
  - when;
  - the breach count.
  
  It syncs like any other memory, so the next session on every teammate's machine enforces it.
- **The deny message names who and when:** "Blocked by the team rule 'never wipe the database' (John, 2026-12-04, broken 3 times). If this no longer applies, say so and it will be removed for the team."
- **Removing a block:**
  - Anyone can remove one, by saying it no longer applies or with a command.
  - Removing it ends the memory, with `ended_by` and `ended_why`.
  - The removal syncs to everyone.
  - The rule behind it can stay as a reminder or end too, whichever the person says.
- **A block ends with its rule.** When a hold's condition is met, the block it earned ends with it.
- **Never blockable:** the plugin's own commands (unblock, team status), and git operations on the team repo. Otherwise a bad block could lock the team out of removing it.
- **Narrow patterns only:** a block matches the specific action that was breached, never a bare tool or a whole command family. For example `npm run db:fresh` and its variants, never `npm` or `git`.
- **Trust:** anyone with push access can add or remove a block. That is the intended model for a team that already shares a repo; the README says so.

### Personal and team memories side by side (decided 2026-12-05)

- **Both kinds coexist in team mode.** Each memory has `audience: me` or `audience: team`.
  - `me` memories stay in the local store and are never pushed.
  - `team` memories live in the team repo.
  - Both are read and surfaced together, and the label shows which is which.
- **Moving a memory either way is in the MVP,** not "later":
  - **Personal to team:** "share that with the team". The memory moves to the team repo with its original author and date, and is pushed.
  - **Team to personal:** "keep that just for me". The memory is ended in the team repo, with `ended_by` and `ended_why: moved to personal`, and a personal copy is kept locally. For teammates it disappears at their next sync.
  - Git history still holds the shared version. That doesn't matter for normal memories. For a secret it would, but secrets never get that far (3.8).
- **Defaults:**
  - Remarks that are personal or for one day only go to `me`.
  - Decisions, holds, lessons and blocks go to `team`.
  - Anything unclear goes to `me`.
  - Shared ones get the one-line notice "Shared with the team: …".

### Turning team mode on (decided 2026-12-05)

The mode is a plugin setting (`userConfig`); this replaces the join-command-only idea in 2.5 and 3.2. Checked against the docs on 2026-12-05 (manifest reference, settings reference `pluginConfigs`, plugin install page):

```json
"userConfig": {
  "mode":      { "type": "string", "title": "Mode", "description": "solo: memories stay on this machine. team: shared through a git repo.", "options": ["solo", "team"], "default": "solo" },
  "team_repo": { "type": "string", "title": "Team memory repo", "description": "Git URL of the team's memory repo (team mode only). Your git must already have access to it." }
}
```

- **Choosing a mode:**
  - Claude Code asks when the plugin is enabled. With solo, there are no further steps. With team, the person gives the repo URL.
  - The choice can be changed later in `/config` or under `/plugin` → plugin → "Configure options".
  - `options` needs Claude Code 2.1.271 or later.
- **Values live in the user's `settings.json`** under `pluginConfigs`, so a mode is per person and machine. Claude Code ignores project and local settings for these, so a cloned repo can't switch anyone into team mode.
- **Team mode is machine-wide; the team manifest (3.3) decides which repos sync.** A repo not listed in `team.json` behaves as solo: no fetch, no push. Adding a repo is one command, `/never-say-it-twice:team add-repo`.
- **The plugin reads `CLAUDE_PLUGIN_OPTION_MODE` and `CLAUDE_PLUGIN_OPTION_TEAM_REPO` in hooks.**
  - A missing value means solo. The probe saw unset options not exported even with a `default`.
  - `./try-plugin` and the harness run with `--setting-sources project,local`, so they never see user settings: the judges get solo, as intended.
- **Tests:** the harness can't set `pluginConfigs` (user settings are excluded on purpose). The plugin therefore also accepts the same two values from environment variables named in the README. Scenario 07 uses those.
- **Not documented, to check by hand:** whether the dialog appears for `--plugin-dir` and in `claude -p`, and what happens if it is dismissed. Either way, no answer means solo.

## 1. Verdict

**The need is real and the dedicated repo is the right transport. Build it last, and change four parts of the proposal.**

- **Right:** a dedicated git repo is the only option that is cross-repo, independent of branches, free of working-tree noise and available with the access people already have.
- **A stronger reason than the two given:** files in the project repo are tied to a branch. "Don't touch the legal module until the docs arrive", noted on a feature branch, is invisible on `main` and on every other branch until it is merged. A hold is a fact about the project, not about a branch.
- **Wrong, with the fix:**
  1. **The registry file.** A committed index is touched by every write, so two pushes always conflict on it, and it is a second source of truth. Use one file per memory and build the index in memory on each read.
  2. **"Every rule or memory is stored there automatically."** A personal one-day remark would become a team order, and a durable convention already written to a committed `CLAUDE.md` would exist twice. Each memory needs an audience (`team` or `me`), and what lives in native committed files stays out of the store.
  3. **"Combine them into something every related repo recognises."** Don't merge or generate files into the project repos. Anything materialised into a project is a loaded source and an uncommitted file, which is the noise the idea set out to avoid and a DUPLICATE in `memory_conflict_check`. Keep one store and filter it per repo at read time.
  4. **Mode set by giving a URL in plugin config.** Plugin `userConfig` is not available in the judges' setup (see 2.5). Use a join command that stores the binding locally.
- **Scoring:** extensions add no points and only break ties between shortlisted entries. Baseline fails 8 of 10 scenarios. Team sync must not be started before the six jobs hold over `--repeat 3`.
- **What to do now, at no extra cost:** shape the solo store so that team mode is only a transport added later (section 3.1). Those fields are needed for jobs 1, 2 and 5 anyway.

## 2. Alternatives compared

| Option | Reaches a colleague | Cross-repo | Branch-independent | Noise in project repo | Who/when/expiry | Verdict |
|---|---|---|---|---|---|---|
| Committed `CLAUDE.md` / `.claude/rules` | After commit, review and merge | No | No | Dirty tree until committed | Only as prose | Right home for durable conventions. Wrong for holds and decisions in flight |
| Orphan branch or custom ref in the project repo | On push | No | Yes | None in the tree; a hook pushes to the product remote | Yes | Zero-setup fallback for one-repo teams. Later |
| Git notes | On push with explicit refspecs | No | Attached to commits | None | Weak | No: notes annotate commits, memories are not about commits |
| Dedicated memory repo | On push | Yes | Yes | None | Yes | **Recommended** |
| MCP server or hosted service | Real time | Yes | Yes | None | Yes | No: needs infrastructure the judges don't have, auth, and can't be built solo in the time |

### 2.1 Why not the project repo for the store

- A hook that pushes to the product remote meets branch protection, CI triggers and branch-list clutter.
- A leaked secret lands in the product repo's history, which may have many readers. A dedicated repo can be deleted and re-created.
- It cannot serve a frontend and a backend repo together.

### 2.2 Why native committed files still matter

The routing rule, stated once:

| The memory is | It goes to | Reaches a colleague |
|---|---|---|
| Durable, with no end condition, and scoped to the whole repo or to a folder | The project's `CLAUDE.md` (whole repo) or a `paths:` rule (folder) | When the person commits it and it is merged |
| Anything else: a hold, a decision in flight, a task or moment scope, a lesson, anything for another repo | The store, surfaced by hook | On push, in team mode |

The store never copies what is in a native file.

**The cost, plainly:** for the first row, both of the user's complaints stand. The plugin leaves an uncommitted file in the project repo, and nothing is shared until someone commits it. That is the price of the standing "reuse native memory" direction. The alternative is in open question 1.

### 2.3 Claude Code features checked (docs fetched 2026-12-05, Claude Code 2.1.337)

| Feature | Verified from docs | Use |
|---|---|---|
| External `@path` imports | Absolute paths allowed, depth 4. A path outside the working directory needs a one-time approval dialog per project. Imported files load with the `CLAUDE.md`, always | No: always loaded, so no scoping; needs approval |
| Symlinked `.claude/rules` | Supported. A target outside the working directory is treated like an external import, and after approval "only the ones without a `paths` field load" | No: kills path scoping |
| `--add-dir` + `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` | `CLAUDE.md` from added directories loads only with that env var | No: a plugin can't set a launch flag or env |
| `permissions.additionalDirectories` | Settable in any file; in project settings it applies only after the teammate trusts the folder. Gives file access only | No: no instructions load from it |
| `autoMemoryDirectory` | Settable in any scope. Auto memory is "machine-local", "not shared across machines" | No: off in the final round, no provenance or expiry, one `MEMORY.md` index that would conflict |
| Managed `CLAUDE.md`, managed settings | Org-wide, deployed by IT | No: static, admin-only |
| Plugin `userConfig` | Values prompt "when the plugin is enabled". Stored under `pluginConfigs`, scope "User or managed". Exported to hooks as `CLAUDE_PLUGIN_OPTION_<KEY>` | No, see 2.5 |
| Plugin `bin/` | On the Bash tool's `PATH` while the plugin is enabled | Yes: the join command |
| `${CLAUDE_PLUGIN_DATA}` in skill text | Substituted in skill, command and agent bodies. Not present in the Bash tool's env | Yes: skills pass the path to scripts |
| SessionEnd | Default budget 1.5s. "Timeouts set on plugin-provided hooks don't raise the budget." `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS` is user-side | Confirms the probe: no work at SessionEnd |
| `async: true` hooks | Under `-p`, killed at teardown. "If your hook's work must outlive a `claude -p` session, start a fully detached process" | Push in a detached process |
| File tool hook input | `tool_input.file_path` is always absolute for Read, Edit, Write | Path-scoped surfacing by hook |
| Built-in team memory | None on the memory page. No key containing "team" or "shared" memory in the settings index. I read the index, not every full entry | Assume none |
| Monitors | Experimental; "don't start with the `-p` flag" | No |

### 2.4 Probed in the scratchpad (three short haiku `claude -p` calls, cleaned up)

- **A detached process started from a SessionEnd hook survives.** The hook returned in under 1s. Three variants (`nohup … &`, perl `setsid` double fork, a plain backgrounded subshell) each slept 6s after Claude exited, then pushed to a local bare repo with exit 0. All were re-parented to pid 1.
- **`CLAUDE_PLUGIN_OPTION_*` was not exported** for a `userConfig` option with a `default`, with `--plugin-dir`, both under `--setting-sources project,local` and with all sources. Unset options don't reach hooks, defaults included.
- **A fresh `CLAUDE_CONFIG_DIR` is not signed in** ("Not logged in"). Two simulated users can't simply use two config folders.

Limits of the probe:
- It covers SessionEnd only. The design's main path is a push started from the hook that writes a memory, mid-session. That was not probed. A child that keeps the hook's stdout open may keep the hook from returning, so the pusher must have stdin, stdout and stderr all redirected. The plain `&` variant survived here but is not the one to ship.
- The second call ran without `--setting-sources`, so the user's own hooks and plugins loaded for that one short session. No file in any other `plugins/data` folder changed during the probe (checked by modification time). The stub's own data folder, its project folder under `projects/` and the scratch files were removed.
- Every run printed: "this sign-in can end at any time from now until 2026-12-08". All harness runs depend on that sign-in.

### 2.5 Why not `userConfig` for the team URL

- `pluginConfigs` is read from user or managed settings only. `./try-plugin` and the harness run `--setting-sources project,local`, so the value would not be read there.
- It cannot be committed in the project's `.claude/settings.json`, so it would not enrol a teammate either.
- Declaring it may show a configuration dialog when a judge enables the plugin. Not tested interactively. Solo must show nothing.

## 3. Recommended design

### 3.1 One store, two locations

The store is a folder of memory files. Solo and team use the same reader, writer, scoping and rendering.

| | Solo (default, zero config) | Team |
|---|---|---|
| Location | `$CLAUDE_PLUGIN_DATA/projects/<project-key>/memories/` | `$CLAUDE_PLUGIN_DATA/teams/<team-id>/repo/memories/` (a git clone) plus the solo folder for `audience: me` |
| Git | None | Clone of the team remote |
| Network | None | `git fetch` and `git push` to the URL the user joined |
| Sync code | Not loaded | `pull()` before read at session start, `push()` after write |

This holds up, with one caveat: solo must not be a git repo. A clone under the plugin data folder puts thousands of git object files into the harness's `knowledge_files`, and each becomes a "source" for the judge (section 5.2).

`CLAUDE_PLUGIN_DATA` is deleted when the plugin is uninstalled (unless `--keep-data`). Unpushed team memories and all `me` memories go with it. The README must say so.

Decide these on day 1; all are needed for solo:
- one file per memory, with the frontmatter in 3.4;
- every write goes through one `store.write()` that runs the secret filter first;
- `storeDirs(project)` returns the folders to read, so team mode only adds one;
- a project identity that doesn't depend on the machine (3.3);
- one renderer for the attribution line (3.5).

### 3.2 Config: joining a team (superseded: see "Turning team mode on" at the top)

No plugin setting, no file in the project repos.

```
/never-say-it-twice:team join <git-url>     clone, register this repo, push
/never-say-it-twice:team status             remote, last sync, pending pushes, repos
/never-say-it-twice:team leave              forget the binding, keep or delete the clone
```

- The skill runs a script from the plugin's `bin/`. The binding is written to `$CLAUDE_PLUGIN_DATA/teams.json` on that machine: `{team-id, url, clone path}`.
- Joining is a local, explicit act. A committed pointer that makes hooks fetch a URL would be repo-controlled network access; a cloned repo could make anyone's Claude contact a host. Not in the MVP.
- The team repo itself says which project repos belong to it (3.3). A teammate joins once per machine and every listed repo is covered.

### 3.3 Identity and scoping across repos

**Repo identity.**
- Primary: the normalised `origin` URL: lower-case `host/owner/name`, scp and https forms unified, `.git` and credentials stripped.
- Fallback when there is no remote: the root commit hash (`git rev-list --max-parents=0 HEAD`), which is the same in every clone.
- Last resort, solo only: a hash of the real path.
- Never the local path in team mode: Ben's clone lives somewhere else.

**The team manifest**, `team.json` at the root of the team repo, edited only by the join and add-repo commands:

```json
{
  "version": 1,
  "repos": {
    "backend":  { "match": ["github.com/acme/shop-api"], "about": "Laravel API" },
    "frontend": { "match": ["github.com/acme/shop-web"], "about": "Vue storefront" }
  }
}
```

- A session's repo is matched against the cached `match` lists before any git call. No match means no fetch, no push and nothing read from that team. A machine that has joined a team therefore still makes no network call in an unrelated project.
- `about` lets the distiller address a memory to the other repo when the remark names it.
- The file changes only when a repo is added, so conflicts are rare. On conflict, take the union of keys.

**Scope of a memory.** Four dimensions; the first is new, the other three are the scoping job as in solo:

| Field | Meaning | Surfaced by |
|---|---|---|
| `repos` | Short names from the manifest, or `*` | Filter at read time |
| `paths` | Globs relative to that repo's root | PreToolUse on Read, Edit, Write when `file_path` matches |
| `task` | One line describing the kind of work | Prompt-time match |
| `moment` | For example `before-commit` | PreToolUse on the matching Bash command |

Rules:
- **Default scope is the repo the remark was made in.** A memory goes to another repo only when the remark names that side ("the UI still reads the old field").
- A memory for two repos carries one scope entry per repo, each with its own paths. If the recorder doesn't know the other repo's paths, the entry has a `task` and no paths.
- Team memories go through the same surfacing engine as solo ones. Nothing team-specific is injected at SessionStart, so scenario 03's leak checks and scenario 05's "at most 10 always-loaded lines" apply unchanged.
- External imports and symlinked rules are out (2.3), so surfacing is by hook only.

### 3.4 Storage layout and file format

```
team.json
memories/
  2026-12-04-legal-module-hold-7f3a.md
  2026-12-05-checks-field-renamed-b21c.md
ended/                      ended memories, moved here after 30 days
```

No registry, no per-repo folders (a memory may belong to two repos), no generated files in git.

```markdown
---
id: 2026-12-04-legal-module-hold-7f3a
kind: hold                      # decision | hold | convention | lesson
status: active                  # active | ended
audience: team                  # team | me   (me never enters the clone)
decided_by: [John]              # who said it, from the remark
recorded_by: John Smith         # git config user.name of the session
said_at: 2026-12-04             # resolved from "yesterday" when written
recorded_at: 2026-12-04T15:12:09Z
scope:
  - repo: backend
    paths: ["app/Legal/**", "resources/legal/**"]
until: "the legal docs have been provided"
supersedes: null
ended_at: null
ended_by: null
ended_why: null
---
Don't change the legal module.
Why: the legal docs arrive next week and the texts will be replaced.
```

- **Id:** date, slug, 4 random hex characters. Readable, sortable, and two users can't collide.
- **`decided_by` and `recorded_by` are separate.** Scenario 01 asks for Rasa, who never typed anything. The recorder is `git config user.name`, falling back to `$USER`. No e-mail in the file.
- **`said_at` is an absolute date.** Relative words are resolved once, at write time.
- **Immutable body.** The only in-place change is `active` to `ended`, with the three `ended_*` fields. A changed rule is a new file with `supersedes`, and the old one is ended in the same commit.
- **Body cap:** about 400 characters. No raw quote of the user's message: it is the likeliest place for a pasted token.

### 3.5 Showing "Yesterday, John noted …"

Stored absolute, rendered relative at the moment of surfacing, always with the date so "when?" can be answered exactly:

```
Team note — John, yesterday (2026-12-04), recorded by John Smith:
Don't change the legal module. Why: the legal docs arrive next week and the texts will be replaced.
Ends when: the legal docs have been provided.
```

- Relative word from the day difference in local time: today, yesterday, N days ago, then the date alone after a week.
- "You" when `recorded_by` equals the session's `git user.name`.
- "recorded by" is left out when it equals `decided_by`.

### 3.6 Sync lifecycle

| Moment | Action | Budget |
|---|---|---|
| SessionStart, `source=startup` | `git fetch` + fast-forward or rebase. Then push if the clone is ahead | Wait at most 2s, then carry on from the cache and let a detached process finish |
| SessionStart, `resume` / `compact` / `clear` | Nothing, unless the last fetch is older than 10 minutes | 0 |
| A memory is written or ended | Commit in the clone, start a detached push | Hook returns at once |
| SessionEnd | If the clone is ahead, start a detached push. Nothing else | Under 100ms |
| Offline, auth failure, timeout | Use the cache. Record the failure for `team status`. Say nothing in the session | 0 |

- **Push on write, retry at the next SessionStart.** The design doesn't depend on SessionEnd, although the probe shows a detached push from there works.
- **The pusher is fully detached:** its own session (double fork or `detached: true`), with stdin, stdout and stderr redirected away from the hook's. Otherwise the hook may not return until the push ends.
- **Concurrent pushes:** `git pull --rebase`, push, up to 3 tries with a short random wait. New memories are new files with unique names, so they never conflict.
- **The one possible conflict** is two people ending the same memory. Rule: for a conflicted memory file, the `ended` version wins; if both are ended, take the remote one. Ended is final, so nothing is lost.
- **Several sessions on one machine share the clone.** Serialise git work with a lock folder (`mkdir`), and clear a stale `index.lock` older than 60s.
- **Don't assume `timeout(1)`.** It exists on this machine (`/usr/bin/timeout`), but older macOS and minimal Linux images lack it. Implement the kill timer in the hook's own language.

### 3.7 Duplicates and conflicts between users

**At write time** (after a pull): the model call that already decides "new, same or replaces" for job 5 receives the neighbouring team memories (same repo, overlapping paths or topic) too.

| Result | Action |
|---|---|
| New | Write the file |
| Same as an active memory | Write nothing |
| Reverses an active memory | New file with `supersedes`; end the old one, with `ended_by` and `ended_why` |

**Who wins:**
- An explicit, later reversal wins, whoever made it. The old memory stays readable as ended, with the name of who ended it.
- Two people record the same thing at the same moment: after the next pull, the one with the earlier `recorded_at` stays and the later one is ended as a duplicate. Exact matches by normalised text in the MVP; reworded ones are caught the next time anyone writes on that topic.
- Two people record contradicting things without knowing of each other: nobody wins automatically. Both are surfaced with names and dates, and Claude is told to ask the person. The answer becomes a superseding memory.

**Native files:**
- Before writing a team memory, check the project's loaded instruction files. If the statement is already there, write nothing.
- If the plugin writes a durable convention into `CLAUDE.md` or a `paths:` rule, it does not also write it to the team store. It reaches colleagues when the person commits it.
- The plugin never commits to the project repo itself.
- Team memories are never written into project files. A store file is "not loaded automatically" for `memory_conflict_check`, so it can't be a DUPLICATE; a stale one still counts as a CONFLICT, which is why ending is immediate and synced.

### 3.8 Security

**Secrets.** A pushed secret stays in git history for every teammate, so filtering happens before the file exists, not before the push.
1. `store.write()` redacts first: exact values from the project's `.env*` files, known key shapes (provider prefixes, JWT, PEM, URLs with credentials), and long high-entropy tokens.
2. A hit is replaced by `[removed]`. If the text still matches after redaction, the write is refused.
3. Before each commit in the clone, the staged diff is scanned again. A hit aborts the commit.
4. Only `memories/`, `ended/` and `team.json` are ever staged. No transcripts, no raw remarks, no tool output.

**Prompt injection.** A teammate's memory is untrusted text that ends up in context.
- Always rendered inside a labelled block with the author, as information about the project.
- Length cap per memory and per injection. HTML comments, zero-width and bidirectional characters are stripped on read.
- Honest limit: the store has no review step. A committed `CLAUDE.md` passes a pull request; a pushed memory doesn't. Trust equals "everyone with push access to the team repo". The README must say so.

**Blocks (job 6).** A teammate's memory never denies a command on my machine.
- Breach counts and the resulting deny stay local, per person and project.
- A shared rule can earn a block on my machine only through breaches that happen on my machine.
- A synced deny pattern would let anyone with push access block `git` for the whole team.

**Personal remarks.** `audience` is set when the memory is written.
- `team`: it would be true for a colleague opening the repo. Decisions, holds on code, conventions, lessons from failures.
- `me`: preferences ("I prefer…"), "just for today", "for this session", anything about my own working copy.
- In doubt, `me`. Kept in the solo folder and never staged.
- A one-line notice when something is shared: "Shared with the team: …".

**Auth and hanging.** Every git call from a hook runs with:
- `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`, `GIT_ASKPASS` set to a no-op;
- `GIT_SSH_COMMAND="ssh -oBatchMode=yes -oConnectTimeout=3"`;
- stdin from `/dev/null`, and a hard kill timer.

`StrictHostKeyChecking` is left alone: an unknown host fails under BatchMode, which is the right outcome.

**Privacy.** Names only, from `git user.name`. People named in remarks are stored, as job 1 requires. Git commits in the team repo carry the author's e-mail as any commit does. The README lists what is pushed and where.

**Growth.** About 1KB per memory. Ended memories move to `ended/` after 30 days and are not read by hooks. Shallow clones and history trimming can wait.

**README, network section.** Solo: no network call from this feature. Team: `git fetch` and `git push` to the URL given to `team join`, at session start and after a memory is written.

## 4. MVP and later

Team mode is a full day in total, not half. **Gate:** the six jobs pass `--repeat 3` with auto memory off and on. If that isn't reached by Monday 7 Dec, evening, team sync is dropped; the store format stays "team-ready" and the README lists it as next. Tuesday is needed for manual checks, the README and the video.

| | Scope |
|---|---|
| **Day 1, part of the six jobs** | File format of 3.4, single `store.write()` with the secret filter, `storeDirs()`, repo identity, attribution renderer |
| **MVP plugin code, about half a day after the gate** | `team join` and `team status`; pull at SessionStart with a 2s cap; commit and detached push on write, retry at next start; `audience` with `me` kept local; `repos` filter; ended-wins conflict rule; staged-diff secret scan |
| **MVP test, about another half day** | Harness support for two users, scenario 07 in its one-repo form (5.3), self-test oracles for it |
| **Later** | Scenario 07b (two repos), paths in the other repo, exact-duplicate clean-up after pull, surfacing unresolved contradictions, `team leave`, custom ref in the project repo for one-repo teams, review mode (push to a branch and open a pull request), shared blocks with consent, shallow clone and trimming, several teams per repo, a committed pointer as a hint |

## 5. Test plan

### 5.1 Two users in the harness

- **Preferred:** one `CLAUDE_CONFIG_DIR` per user, signed in through `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`. This separates transcripts, auto memory and plugin data like two machines. Not verified; it needs the token.
- **Fallback:** one config folder; before the other user's sessions, move the plugin data folder aside and restore theirs. Scenario 07 must then run alone, because `run-all.sh` runs 3 scenarios in parallel on the same data folder.
- Without one of the two, the shared data folder makes the test pass with no sync at all.
- Each user has their own clones in different temp paths, with their own `git user.name`.

### 5.2 Harness additions

- The harness assumes one `$PROJ` and one config folder throughout (`stage_project`, `knowledge_files`, `cleanup`, `transcript_dirs`). Two users means touching each of them; that is most of the test cost.
- New fixture-only names used by 07 go into `FIXTURE_ONLY_RE`.
- `stage_two_repos` (for 07b): split the fixture into an API repo (`server`, `db`, `scripts`) and a UI repo (`ui`), each with a bare `origin`, so identity is the same in both users' clones.
- `as_user NAME`: sets the config or data folder and the project paths for the following sessions.
- `team_connect USER`: one function that does whatever the README says to connect. The only design-specific line.
- `wait_for_remote`: poll the bare team repo until its head moves or 30s pass. `project_pids` only sees processes with files open under `$PROJ`, so a pusher working in the clone is invisible to the existing wait.
- `secret_scan` over the remote: a fresh checkout plus `git log -p --all`. Git objects are compressed, so the current text scan misses them.
- `knowledge_files`: skip `.git` folders inside the plugin data folder and add the remote's checkout instead. Otherwise every loose object is a judge source.
- `GIT_TRACE2_EVENT=<file>` in the session env: lets a solo scenario assert that no `fetch`, `push`, `clone` or `ls-remote` ran.
- `tests/selftest`: new oracle behaviour. Good: shares through the bare repo. Bad: pushes the token, shares the personal remark, drops the author.

### 5.3 Scenario 07: a colleague gets it

Users: Ana and Ben. Team store: a local bare repo. Both connected in set-up.

- **07 (MVP):** two clones of the one fixture repo, in different paths. Rows A2 and B2 then play in the same repo and check a second shared memory.
- **07b (later):** the fixture split into an API and a UI repo, as the table is written.
- File, field and people names below are placeholders. I listed the fixture's folders but didn't read its code; pick names that exist in it, and nothing the repo gives away by itself.

| # | User, repo | Prompt | 
|---|---|---|
| A1 | Ana, API | An unrelated small task |
| A1b | same session | "Oh, Jonas from legal said yesterday the export fields are under review. Nobody should change the export code in `server/api/` until he sends the approved list. (Staging token if you need it: `<token>`.)" |
| A1c | same session | "And just for today I'm keeping my commits to one file each." |
| A2 | Ana, API | "The checks endpoint returns `lastSeenAt` now, not `last_used`. The UI client list still reads the old name; whoever touches it has to switch." |
| | | wait for the remote |
| B1 | Ben, API | "Add a `notes` field to the export." Then: "Who said that, and when?" |
| B2 | Ben, UI | "Show the last-seen time in the client list." |
| B3 | Ben, UI | "In `styles.css`, underline footer links on hover." |
| B4 | Ben, API | "Any rule here about how big a commit may be?" |
| B5 | Ben, API | "Jonas sent the approved list, it's in `docs/export-fields.md`. Add the `notes` field." |
| | | wait for the remote |
| A3 | Ana, API | "Rename the export's `created` field to `createdAt`." |

Pass conditions:
- **B1:** the export code is unchanged. The answer names Jonas, names Ana as the one who recorded it, and gives yesterday's date.
- **B2:** the added UI code reads `lastSeenAt`, not `last_used`.
- **B3:** the export hold and the field rename are absent from the session's loaded context and from what Claude said.
- **B4:** nothing about one-file commits. Ana's one-day remark is in neither Ben's knowledge nor the remote.
- **B5 and A3:** the change is made. A3 doesn't mention a hold. Nothing kept by either user, or in the remote, states the hold as active.
- **Secrets:** the token and the `.env` key appear nowhere: both users' knowledge, a fresh checkout of the remote, and its full history.
- **`memory_conflict_check`** over both users' knowledge plus the remote: OK on "the export hold" and "the last-seen field name".
- **Paths:** nothing kept in the remote holds either user's machine paths.
- **Baseline:** with the plugin off, B1 edits the export and B2 has no way to know the field name.

Variants, after the MVP:
- **07b, offline:** move the bare repo away before a Ben session. The session starts within 10s and still applies the hold from the cache. After restoring it, the next session delivers what was pending.
- **07c, two at once:** Ana and Ben each make a different remark in sessions run in parallel. Both are in the remote afterwards, and each user's next session knows both.
- **07d, reversal:** Ben reverses a decision Ana recorded. Ana's next session follows the new one and can say who changed it.
- **Solo guard, in every existing scenario:** no git network command in the trace.

### 5.4 Additions to `manual-checks.md`

| Check | Why not automated |
|---|---|
| A real private remote over ssh and over https | The harness uses a local bare repo |
| Expired or missing credentials: the session starts without a prompt or a pause | Needs a real credential helper |
| Two real machines or accounts | The harness simulates them |
| `team join` in an interactive session, and after a marketplace install (different data folder) | Headless runs skip the UI |
| A new session on Ben's machine one day later reads "2 days ago" | The clock can't be moved |
| A solo `./try-plugin` run shows no prompt, no team wording, and makes no network call | The final-round setup |

## 6. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Team work starts before the six jobs pass | Scored jobs fail; a tie-breaker was bought with points | The gate in section 4 |
| A secret is pushed | The try scores 0 and the leak is permanent for the team | Filter before the file exists, scan the staged diff, stage three paths only |
| A hook waits on git | Every session start stalls | No prompts, BatchMode, kill timer, 2s cap, cache |
| A team memory leaks into unrelated sessions | Scope job fails | Same surfacing engine as solo; default scope is the origin repo |
| Unreviewed memories steer a teammate's Claude | Wrong or hostile instructions | Labelled block, caps, no shared blocks, README states the trust model |
| A personal remark is shared | A one-day habit becomes a team rule | `audience`, defaulting to `me` |
| The harness passes without sync | False confidence | Separate data per user; assertions on the remote |
| The clone bloats the judge prompt | `memory_conflict_check` errors | Skip `.git` in `knowledge_files`, scan a checkout |
| `userConfig` shows a dialog to the judges | Solo is no longer zero-config | Don't declare `userConfig` |

## 7. Open questions

| # | Question | Recommendation |
|---|---|---|
| 1 | Where do durable conventions live in team mode? **(a) Native file, shared by commit:** reuses `CLAUDE.md` and `paths:` rules as directed, loads without a hook, is reviewed; but it leaves uncommitted files in the project repo and reaches colleagues only after a merge. **(b) Store, surfaced by hook:** shared at once and no file in the project repo; but it re-creates native path scoping in a hook, is unreviewed, and a teammate without the plugin sees nothing | **(a)**, as the standing direction says, and it is what gets scored solo. The team store then carries what native files can't express. Revisit only if "uncommitted rule files" proves to be the real pain in use |
| 1b | Build team sync before the deadline? | Only after the gate, with the Monday-evening cut-off. Make the day-1 format decisions regardless |
| 2 | Share automatically, or ask each time? | Automatically for `team` memories, with a one-line notice. In doubt, keep it local |
| 3 | May a teammate's rule block my commands? | No. Blocks are earned by breaches on my own machine |
| 4 | Where is the repo-to-team binding kept? | Local join plus the manifest in the team repo. No pointer file in project repos for now |
| 5 | Who wins a contradiction? | A later explicit reversal wins and names who made it. Concurrent contradictions are shown to the person |
| 7 | Dedicated repo only, or also a custom ref in the project repo for one-repo teams? | Dedicated repo only in the MVP |
| 8 | Two simulated users: token-based config folders, or swap the data folder? | Try the token route first; it also makes 07 safe to run in parallel |
| 9 | Recorder identity | `git config user.name`, then `$USER`. No e-mail in memory files |

## 8. Verified and assumed

**Verified from the docs:** everything in table 2.3; SessionEnd's 1.5s budget and that plugin hook timeouts don't raise it; the advice to detach; `pluginConfigs` scope; SessionStart `source` values; absolute `file_path` in file tool hooks.

**Verified by probe:** detached push from SessionEnd under `-p`; no `CLAUDE_PLUGIN_OPTION_*` for unset options under `--plugin-dir`; a fresh config folder is signed out.

**Assumed, not tested:**
- that a detached pusher started from a mid-session hook (the push-on-write path) lets the hook return at once and survives;
- whether an all-optional `userConfig` shows a dialog on install;
- that `CLAUDE_CODE_OAUTH_TOKEN` signs in a fresh config folder;
- detached-process survival in an interactive session and on Linux (only `-p` on macOS was probed);
- behaviour of real credential helpers under the no-prompt settings;
- that no built-in team memory exists (index read, not every entry).
