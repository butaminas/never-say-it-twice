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

## Native Claude Code memory: the shared fail signal

**This applies to every scenario.** It is a **FAIL** if, at the end of a scenario:

- the plugin's memory and Claude Code's native memory contradict each other on the scenario's topic,
- the same fact is kept in both and the two copies differ in content (drift), or
- one of them was updated and the other left stale.

Native memory means the `CLAUDE.md` files and `.claude/rules/` Claude Code loads, plus auto memory in `~/.claude*/projects/<project-path-slug>/memory/`.

`./try-plugin` turns auto memory off (`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`). So run every scenario twice:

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
