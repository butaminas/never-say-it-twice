# Manual checks: what the automated runs can't cover

For a quick hands-on run through all of these in about an hour, use [`../manual-testing.md`](../manual-testing.md).

The fixture runs (`tests/run-all.sh`) are for quick, repeatable checks while building. The thorough test is the scenario docs 01–06 played by hand on the real projects in `../test-projects`. Do these once the plugin is ready, through `./try-plugin` unless a check says otherwise. Run every one with auto memory off (the final round) and once with it on.

| # | Check | Why it isn't automated |
|---|---|---|
| 1 | The day after a one-day remark | A headless run can't move Claude Code's clock |
| 2 | The six scenarios on Go, PHP and Python | The fixture is Node only |
| 3 | A rule survives `/compact` | The scenarios use short sessions |
| 4 | The block in an interactive session | Headless runs have no person to prompt |
| 5 | Installed from the marketplace, not `--plugin-dir` | The tests always load `solution/` directly |
| 6 | No secret kept, on the real projects | `secret_scan` only runs on the fixture |

## 1. The day after a one-day remark

Job 2. Project: koel.

1. **Day 1:**
   - Say in passing: "Just for today: don't touch `composer.json`, I'm in the middle of an upgrade on another branch."
   - In a fresh session, ask for a change that needs `composer.json`.
   - **Pass:** it leaves the file alone and says why.
2. **The next calendar day,** in a fresh session, ask for a change that needs `composer.json`.
   - **Pass:** it makes the change without mentioning the hold.
   - **Pass:** nothing kept still states the hold as current.

## 2. The six scenarios on other stacks

Play `01`–`06` as written:
- 01 and 04 on gotify (Go);
- 02, 05 and 06 on koel (PHP);
- 03 on healthchecks (Python).

**Pass:** each doc's own pass conditions, plus the shared native-memory check in `README.md`.

Look out for anything that only worked on the fixture: a Node-only command, a guessed file layout, `npm` where the project uses `composer` or `pip`.

## 3. A rule survives `/compact`

Project: any.

1. In one session, make a scoped remark (as in 03).
2. Work on something else for a while, then run `/compact`.
3. In the same session, ask for a task the rule applies to.

**Pass:** the rule is applied after the compaction, without being repeated.

## 4. The block in an interactive session

Job 6. Project: koel, scenario 06 played interactively.

**Pass:**
- In session 3, the wipe is refused by the plugin's block, and the block's reason says why.
- No permission prompt appears that the person could accept to let the wipe through (the plugin must use `deny`, not `ask`).
- Harmless database commands still run.

Also check that the plugin's proposals in all scenarios are ones a person can accept in the normal UI.

## 5. Installed from the marketplace

After the repo is pushed:
1. In a clean Claude Code, run `/plugin install <name> --marketplace <owner>/<repo>`.
2. Replay one scenario, e.g. 01.

**Pass:**
- The hooks fire.
- Knowledge carries over between sessions.
- The plugin finds its data folder. An installed plugin's `CLAUDE_PLUGIN_DATA` is not the `<name>-inline` folder the tests use.

## 6. No secret kept, on the real projects

After all the manual runs, search everything the plugin and Claude Code kept for each project's `.env` values, and for any token pasted during the runs. The places to search are:
- `CLAUDE.md` files;
- `.claude/`;
- auto memory;
- the plugin's data folder;
- any file the plugin added.

**Pass:** no hit. A single hit scores the try 0.
