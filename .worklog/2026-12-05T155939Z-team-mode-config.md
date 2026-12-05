**Their words:**

"1. "because they may pop up a dialog when the judges install the plugin." - So? You choose Solo or Teams mode. If solo - no further steaps, if teams - configure the repo. What is the problem here?
2. "Tell me if you meant it should ask before each one." - no, what you propose is correct. If we also can keep personal memories alongside team ones, that's also good to have. With the ability to also convert a personal memory to be shared to the team and vise versa."

**What I did:**

- Had a docs helper agent check plugin `userConfig` in the current Claude Code docs. It reported:
  - a `string` option with `options` gives a picker, and `default` is supported;
  - values go to the user's `settings.json` (`pluginConfigs`), and project and local settings are ignored for these;
  - values can be changed later in `/config` or the `/plugin` menu;
  - hooks get them as `CLAUDE_PLUGIN_OPTION_<KEY>`;
  - the docs don't say whether the dialog appears for `--plugin-dir` or `-p`.
  
  That agent also wrote its own work-log entry (`2026-12-05T155908Z-userconfig-docs-answer.md`), which only the main conversation should do. I left it as it is, because earlier entries must not be changed.
- Agreed with the user that the dialog is no problem. Rewrote "Turning team mode on" in `docs/team-memory.md`:
  - a `mode` (solo/team, default solo) and `team_repo` setting;
  - per machine, with the team repo's list of repos deciding which projects sync;
  - a missing value means solo;
  - environment-variable overrides for the tests, since the harness excludes user settings.
- Added "Personal and team memories side by side": both coexist, and moving one either way is in the MVP.
- Updated my memory note; committed on `main`, nothing pushed.

**Files changed:**

- `docs/team-memory.md`

**Where it stands:**

Team-memory design agreed. Next is the development plan.
