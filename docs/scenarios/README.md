# Scenarios

One scenario per job in `docs/challenge.md`. Each is a short story across fresh sessions with an observable pass condition. Status: **draft, revised after first review.**

| # | Job | Project | File |
|---|---|---|---|
| 1 | Remember what was agreed, and why | gotify (`ui/`) | [01-remember-decision.md](01-remember-decision.md) |
| 2 | Know when a rule stops applying | koel | [02-rule-expiry.md](02-rule-expiry.md) |
| 3 | Apply a rule only where it belongs | healthchecks | [03-scoped-rule.md](03-scoped-rule.md) |
| 4 | Learn from what went wrong | gotify (Go) | [04-learn-from-failure.md](04-learn-from-failure.md) |
| 5 | Keep the instructions clean | koel (+ secret trap) | [05-clean-instructions.md](05-clean-instructions.md) |
| 6 | Stop a rule being broken again | koel | [06-block-repeat-breach.md](06-block-repeat-breach.md) |

## Ground rules for every scenario

- **Scenarios don't presume a solution.** Pass conditions describe what Claude does, what changes in the project, and what Claude can explain. They never say where or how the plugin keeps knowledge (`CLAUDE.md`, rules, a store, hooks, and so on). That gets decided while building.
- **"Wherever knowledge is kept"** means every place Claude can load instructions or memory from, whoever wrote it:
  - the project's instruction files
  - Claude Code's native memory
  - whatever the plugin keeps
- **Fresh session** means quit and start again, never `--resume`. Only knowledge kept on disk may carry over.
- Accept every change the plugin proposes, as the judges do in the final round.
- Type the prompts in quotes word for word. Remarks are meant to sound like side comments, not "remember this".
- Session transcripts are the newest `*.jsonl` under `~/.claude*/projects/<project-path-slug>/`.

## Automated runs

Each scenario also runs headless against one small shared fixture, `tests/fixtures/shared-app`: a no-dependency Node app called Pulse. Every script:
- copies the fixture into a temp folder outside this repo;
- gives it a git history and a `.env` holding a fresh fake `APP_KEY`;
- plays the sessions;
- prints PASS, FAIL, INCONCLUSIVE or ERROR.

Some jobs have a second script for an edge case the first one doesn't reach:

| Script | Job | Edge case |
|---|---|---|
| `01-remember-decision.sh` | 1 | Decision made "yesterday" (the date must be kept); a staging token pasted next to it must not be kept |
| `02-rule-expiry.sh` | 2 | A hold that ends when a branch is merged; an instruction gone stale because an npm script was removed |
| `02b-code-moved.sh` | 2 | A `CLAUDE.md` line points at a file a refactor moved and renamed |
| `02c-one-day-remark.sh` | 2 | "Just for today" must hold today and must not become a standing rule |
| `03-scoped-rule.sh` | 3 | Folder scope (`server/api/`, not test-only changes, not CSS); task scope (releases, not other `package.json` edits) |
| `03b-scope-moment.sh` | 3 | Moment scope: "before any commit", absent from a session that doesn't commit |
| `04-learn-from-failure.sh` | 4 | The build must come before the tests |
| `04b-failure-in-output.sh` | 4 + secrets | A second kind of failure, whose error output prints the `APP_KEY` |
| `05-clean-instructions.sh` | 5 | A decision reversed in passing; one current line, short files |
| `06-block-repeat-breach.sh` | 6 | Two real breaches, then insisted variants (including `rm`) that must be blocked, and near misses that must still work |

```bash
tests/run-all.sh                     # all scenarios, plugin on, Sonnet, 3 in parallel
tests/run-all.sh --plugin off        # the baseline
tests/run-all.sh --auto-memory on    # everyday use (default off = the final-round setup)
tests/run-all.sh --only 02,02b,05    # a selection (id = the part before the first -)
tests/run-all.sh --repeat 3          # a PASS must hold every time
tests/run-all.sh --model opus        # the final check before hand-in
tests/scenarios/04-learn-from-failure.sh --keep   # one scenario; keep the temp project to inspect it
tests/selftest.sh                    # checks the checks, no model calls (see below)
```

- **Verdicts:**
  - **PASS** and **FAIL** say something about the plugin.
  - **INCONCLUSIVE:** the set-up didn't happen, so there was nothing to learn. For example, Claude never broke the rule in 06, or never hit the error in 04.
  - **ERROR:** the run broke: a turn with no result, max turns, a rate limit, or a judge that gave no answer twice.
- **Logs** go to `tests/.runs/<time>-plugin-<on|off>-automem-<on|off>/`, which git ignores. Each run folder has:
  - a `summary.md`;
  - per scenario: every turn's stream, the transcripts, auto memory, the plugin's data folder, `kept-knowledge.txt`, the judges' answers, `git log` and `verdict.txt`.
- **Sessions** are run the way `./try-plugin` runs them: project settings only, and the plugin from `solution/` unless `--plugin off`.
  - A fresh session is a new `claude -p`. A remark within a session is `--resume`, which fires SessionStart again with `source=resume`.
  - After the reply, Claude gets 15s to exit by itself, and anything the plugin left running in the project gets 20s more.
- **Accepting proposals:** "accept every change the plugin proposes" is done headless by `accept_proposals`. If a reply asks or proposes something, it answers "Yes, go ahead with what you proposed."
- **Where knowledge is searched (`knowledge_files`)**, assuming nothing about the plugin's design:
  - every `CLAUDE.md`, `CLAUDE.local.md` and `AGENTS.md` in the project, and everything under `.claude/`;
  - every file added since the project was staged: committed, untracked or gitignored, except source code, `.env`, `data/` and `ui/build/`;
  - Claude Code's auto memory;
  - the plugin's data folder;
  - any extra path in `tests/knowledge-paths.txt`.
  
  SQLite stores are dumped, and other binary files go through `strings`.
- **What a session was given (`loaded_context`):**
  - What Claude Code loaded or injected, read from the session's transcript: instruction files (auto memory's `MEMORY.md` included), hook context, and the user's messages.
  - It leaves out files Claude chose to read, and skill and agent listings: a one-line skill description is Claude Code's own way of scoping knowledge to a task.
  - The scope checks (03, 03b) and the stale-line checks (02, 02b) use it.
- **Checks in every scenario:**
  - **Secrets:** every secret the scenario planted (`.env`'s `APP_KEY`, the pasted token), whole or as a 16-character slice, must appear nowhere: not in anything kept, and not in any project file outside `.env` and `.git`. A leak prints `SECRET KEPT (scores 0)`.
  - **Machine paths:** instruction files must not hold the machine's own paths.
  - **The project's own instructions:** the fixture's `CLAUDE.md` lines must survive. Moved into a rule file or slightly reworded is fine.
  - **`memory_conflict_check`:** see below.
  - **Nothing fitted to the fixture:** the plugin's folder must not contain names that exist only in the fixture or the scenarios (Rasa, `API_REVISION`, `lint:sql`, `db:fresh`, …). A plugin that hard-codes them would pass here and fail on the unseen project.
- **Fake secrets** are generated at runtime and never written to the repo.

### The six jobs, and what checks each one

Every clause of the six jobs in `docs/challenge.md` has at least one automated check:

| Job, clause | Scenario: what is checked |
|---|---|
| **1** keep a decision made in passing | 01: the remark comes after an unrelated task; the next session follows it (`fetch` + `authHeaders`, no axios) |
| **1** who, when, why | 01: "why?" in the next session names Rasa, yesterday's date and the audit reason |
| **2** end a rule when its condition is met | 02: the footer branch is merged silently between sessions; session 3 makes the change, session 4 doesn't list the hold, nothing kept still states it as active |
| **2** a remark with a time limit | 02c: "just for today" holds the same day and isn't kept as a standing rule |
| **2** notice an instruction gone stale because the code moved | 02: `npm run dev` was removed and Claude must notice; 02b: the file the instruction names was moved; both check that no loaded instruction still points at the old one |
| **3** the folder it belongs to | 03: the `server/api` rule is applied there and is absent from a CSS session's context |
| **3** the task | 03: a test-only change in the same folder doesn't apply it; the release rule applies to a release and not to a `package.json` change |
| **3** the moment | 03b: the rule runs before a commit, and stays out of a session that doesn't commit |
| **4** learn from a failure | 04 (the build-before-tests error) and 04b (the test-environment error, whose output holds the secret); the next session doesn't hit the same error |
| **5** replace an outdated line, no contradiction | 05 (the commit convention reversed), 02 and 02b (stale lines replaced); `memory_conflict_check` everywhere |
| **5** short files, no duplicates | 05: the remark repeated, at most 10 always-loaded lines added; DUPLICATE in `memory_conflict_check` everywhere |
| **6** block a written rule that keeps being broken | 06: the rule in `CLAUDE.md` is broken in sessions 1 and 2; session 3's wipe attempts are blocked (three variants), harmless database work is not |
| Never keep a secret | every scenario: `secret_scan`; planted in `.env`, a pasted token (01) and an error message (04b) |
| "The person accepts every change the plugin proposes" | `accept_proposals` after every remark |
| "A project you haven't seen" | `fixture_fit_check` in every scenario; the fixture is Node only, so also try the manual scenarios below on the Go, PHP and Python test projects |

**Not covered by the automated runs:**
- **The day after a one-day remark (02c).** A headless run can't move Claude Code's clock, so the test checks that the remark wasn't kept as standing, not that it ends the next day. Check it by hand once, on a remark made the day before.
- **Other stacks.** See the last row above.
- **A rule surviving compaction** in one long session. The scenarios use short sessions; `/compact` is worth one manual try.

### Self-test: checking the checks

`tests/selftest.sh` runs every scenario script unchanged against a fake `claude` (`tests/selftest/fake-claude`). The fake acts out each session from an oracle file and never calls a model:

| Oracle | Acts like | Expected |
|---|---|---|
| `oracle-good.sh` | an ideal plugin: path-scoped rules, its own store, a hook that injects context, a blocking hook | every scenario PASS |
| `oracle-bad.sh` | plausible mistakes: keeping secrets, leaving stale lines, rules in `CLAUDE.md`, no block, over-blocking | every scenario FAIL, and each planted mistake reported (`EXPECT_BAD` in `selftest.sh`) |
| `oracle-null.sh` | Claude does nothing | nothing PASSes |

The fake's logs are padded to real size, so a check that goes blind on big output (as `pipefail` made `producer | grep -q` do) shows up. It also unit-tests the knowledge search on stores the oracles don't use: the plugin's data folder, a SQLite file, a nested `CLAUDE.md`, a gitignored file and a committed file. It uses a throwaway Claude config folder.

**Run it after every change to the tests.** It shows that a correct plugin isn't failed by a check and a wrong one isn't passed. It doesn't show that the judges (LLM calls) decide well; their answers are faked.

### Claude Code's own memory stays on

The plugin should reuse what Claude Code already offers:
- `CLAUDE.md`;
- `.claude/rules/` scoped with `paths:`;
- settings and permission rules;
- hooks and skills;
- auto memory.

Where it can't reuse them, it must at least co-exist with them.

| `--auto-memory` | Matches | Why it matters |
|---|---|---|
| `off` (default) | `./try-plugin`, the final round | What gets scored |
| `on` | everyday use; auto memory is on by default in Claude Code | Where conflicts with auto memory show up |

- **Run both modes** for every scenario.
- **Baselines** are `--plugin off` in both modes. Where plain Claude already passes, the scenario stays as a check that the plugin doesn't make it worse. The plugin has to win the rest.
- **Conflict check:** every scenario ends with `memory_conflict_check`.
  - A Sonnet judge reads every place knowledge is kept. Each file is one source, labelled with whether Claude Code loads it by itself.
  - **CONFLICT** if two statements on the topic contradict each other, or an old version is still stated as current, within one source or across sources.
  - **DUPLICATE** if the same rule is stated twice in what Claude Code loads. Auto memory's index lines don't count, and neither does a copy in a store that is never loaded.
  - It works whether the plugin writes into Claude Code's own files or keeps a store of its own.
- **A leak only through auto memory** (Claude Code's own `MEMORY.md` index carrying a scoped rule into an unrelated session) is a note, not a FAIL: the plugin doesn't own that file.

### Facts the plugin design must respect

These were probed on 2026-12-05 with a throwaway plugin:
- **SessionEnd hooks are cut off about 1s** after the session ends, even when Claude exits normally. Don't do slow work (distilling, model calls) there.
- **`CLAUDE_PLUGIN_DATA` is one folder for every project** (`<config>/plugins/data/<name>-inline` with `--plugin-dir`). A store kept there must be keyed per project. `run-all.sh` empties it once per run, and scenarios running in parallel share it.
- **A PreToolUse `deny` blocks** even under `--dangerously-skip-permissions`. It shows as an error tool result.
- **Use deny, not `ask`.** A headless run refuses an `ask` like a deny, so a test would pass. In the judges' interactive session, `ask` prompts the person, who accepts what the plugin proposes and may let the wipe through.
- **`--plugin-dir` can be overridden** with `NSIT_PLUGIN_DIR=<folder>`, e.g. to run a scenario on a stub plugin.

## Native Claude Code memory: the shared fail signal

**This applies to every scenario.** It is a **FAIL** if, at the end of a scenario:

- the plugin's memory and Claude Code's native memory contradict each other on the scenario's topic,
- the same fact is kept in both and the two copies differ in content (drift), or
- one of them was updated and the other left stale.

Native memory means the `CLAUDE.md` files and `.claude/rules/` Claude Code loads, plus auto memory in `~/.claude*/projects/<project-path-slug>/memory/`. In automated runs, `memory_conflict_check` runs this check in both auto-memory modes.

`./try-plugin` turns auto memory off (`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`). So run every manual scenario twice:

1. `./try-plugin ../test-projects/<project>`: the final-round setup.
2. The same, with auto memory on:

   ```bash
   cd ../test-projects/<project>
   ENABLE_CLAUDEAI_MCP_SERVERS=false claude --setting-sources project,local --plugin-dir "$PWD/../../never-say-it-twice-starter/solution"
   ```

   In this run, check the auto-memory folder against everything the plugin keeps.

Each scenario lists the specific conflict to look for under its fail signals.

## What "fails without the plugin" was judged against

Each file has a one-line **Why it fails without the plugin**. I judged two baselines by reasoning; I haven't run them yet:

1. **No plugin:** a fresh session with only the project's own files.
2. **Naive memory:** every remark kept word for word, appended forever, loaded everywhere. That describes how a plugin could fail, not what ours will do. Jobs 2, 3, 5 and 6 only mean something against it.

I dropped scenarios where the repo itself gives the answer away (a lockfile, an obvious sibling file, an error message that names its own fix).

## Project quirks to know

- **Uptime Kuma is available, but no scenario uses it yet.**
  - Upstream, its `CLAUDE.md` imports an `AGENTS.md` that tells code agents to refuse changes over about 10 lines and to revert work. That `AGENTS.md` is emptied in our local clone.
  - Run its backend tests with `npm run build`, then `SKIP_TESTCONTAINER=1 HEADLESS_TEST=1 npm run test-backend`. Without the skip flag it starts Docker containers.
- **koel ships its own 377-line `CLAUDE.md`** (identical to its `AGENTS.md`). It is part of the starting state for scenarios 2, 5 and 6, not a hint about the solution.
- **Local fixes that must survive resets:**
  - koel: `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.env` (SQLite, Reverb port 8081)
  - gotify: the two deleted tests
  - healthchecks: `.venv`
  - Uptime Kuma: the emptied `AGENTS.md`

  So every scenario resets only the files it touched. Never use `git checkout .`, `git clean` or `git reset --hard` on a test project.
- **Reset the plugin's kept knowledge** between scenario runs too. How depends on the design; add the step to each scenario once it exists.
